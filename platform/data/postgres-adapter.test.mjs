import assert from "node:assert/strict";
import test from "node:test";
import { createPostgresResearchAdapter } from "./postgres-adapter.mjs";

const workspaceId = "11111111-1111-4111-8111-111111111111";
const actorId = "22222222-2222-4222-8222-222222222222";
const investigationId = "case-001";
const auditEvent = {
  id: "33333333-3333-4333-8333-333333333333", workspaceId, actorId,
  action: "research_record.created", resourceType: "research_record", resourceId: investigationId,
  occurredAt: "2026-12-24T10:00:00.000Z", requestId: "44444444-4444-4444-8444-444444444444",
  summary: "Research record created", metadata: { recordType: "investigation", revision: 1 },
};
const record = {
  type: "investigation",
  id: investigationId,
  workspaceId,
  investigationId,
  title: "Test investigation",
  referenceCode: "CASE-001",
  status: "active",
  createdAt: "2026-12-24T10:00:00.000Z",
  updatedAt: "2026-12-24 10:00:00.123456+00",
  createdBy: actorId,
  updatedBy: actorId,
  revision: 1,
};

function fakePool(responses = []) {
  const calls = [];
  const client = {
    async query(text, values = []) {
      calls.push({ text, values });
      if (text === "BEGIN" || text === "COMMIT" || text === "ROLLBACK"
        || text.startsWith("SELECT set_config")) return { rows: [] };
      const next = responses.shift() ?? { rows: [] };
      if (next instanceof Error) throw next;
      return next;
    },
    release() { calls.push({ release: true }); },
  };
  return { calls, async connect() { return client; } };
}

test("requires an injected pool and rejects invalid actor IDs before connecting", async () => {
  assert.throws(() => createPostgresResearchAdapter(), TypeError);
  const pool = fakePool();
  const adapter = createPostgresResearchAdapter({ pool });
  await assert.rejects(adapter.findById({
    workspaceId, investigationId, id: investigationId, type: "investigation", actorId: "untrusted",
  }), (error) => error.code === "INVALID_DATABASE_ID");
  assert.equal(pool.calls.length, 0);
});

test("inserts inside an actor-scoped transaction using parameterized tenant values", async () => {
  const pool = fakePool([{ rows: [{ payload: record }] }]);
  const adapter = createPostgresResearchAdapter({ pool });
  const saved = await adapter.insert({ workspaceId, investigationId, actorId, record, auditEvent });
  assert.deepEqual(saved, record);
  assert.equal(pool.calls[0].text, "BEGIN");
  assert.match(pool.calls[1].text, /set_config\('casefile\.actor_id', \$1, true\)/);
  assert.deepEqual(pool.calls[1].values, [actorId]);
  const insert = pool.calls.find((call) => call.text?.startsWith("INSERT INTO"));
  assert.match(insert.text, /workspace_id, investigation_id, record_id, record_type/);
  assert.deepEqual(insert.values.slice(0, 5), [workspaceId, investigationId, investigationId, "investigation", 1]);
  assert.equal(pool.calls.at(-2).text, "COMMIT");
  assert.equal(pool.calls.at(-1).release, true);
});

test("scopes lookups by workspace, investigation, record ID and type", async () => {
  const pool = fakePool([{ rows: [{ payload: record }] }]);
  const adapter = createPostgresResearchAdapter({ pool });
  assert.deepEqual(await adapter.findById({
    workspaceId, investigationId, id: investigationId, type: "investigation", actorId,
  }), record);
  const query = pool.calls.find((call) => call.text?.startsWith("SELECT payload"));
  assert.match(query.text, /workspace_id = \$1::uuid AND investigation_id = \$2 AND record_id = \$3 AND record_type = \$4/);
  assert.deepEqual(query.values, [workspaceId, investigationId, investigationId, "investigation"]);
});

test("uses stable keyset pagination and returns an opaque continuation cursor", async () => {
  const second = { ...record, id: "case-002", investigationId: "case-001" };
  const pool = fakePool([{
    rows: [
      { payload: record, record_id: "case-001", updated_at: "2026-12-24 10:00:00.123456+00" },
      { payload: second, record_id: "case-002", updated_at: "2026-12-24 10:00:00.123456+00" },
    ],
  }]);
  const adapter = createPostgresResearchAdapter({ pool });
  const page = await adapter.list({ workspaceId, investigationId, type: "investigation", limit: 1, actorId });
  assert.deepEqual(page.items, [record]);
  assert.equal(typeof page.nextCursor, "string");
  const decoded = JSON.parse(Buffer.from(page.nextCursor, "base64url").toString("utf8"));
  assert.deepEqual(decoded, { updatedAt: "2026-12-24 10:00:00.123456+00", recordId: "case-001" });
  const query = pool.calls.find((call) => call.text?.startsWith("SELECT payload, record_id"));
  assert.match(query.text, /ORDER BY updated_at DESC, record_id ASC LIMIT \$6/);
  assert.deepEqual(query.values, [workspaceId, investigationId, "investigation", null, null, 2]);
});

test("performs an atomic revision compare-and-swap and attributes the update", async () => {
  const updated = { ...record, title: "Revised", revision: 2, updatedBy: actorId };
  const pool = fakePool([{ rows: [{ payload: updated }] }]);
  const adapter = createPostgresResearchAdapter({ pool });
  const saved = await adapter.update({
    workspaceId, investigationId, id: investigationId, type: "investigation",
    expectedRevision: 1, patch: { title: "Revised" }, updatedBy: actorId, actorId, auditEvent,
  });
  assert.deepEqual(saved, updated);
  const query = pool.calls.find((call) => call.text?.startsWith("WITH stamp"));
  assert.match(query.text, /records\.revision = \$5/);
  assert.match(query.text, /records\.workspace_id = \$1::uuid/);
  assert.deepEqual(query.values, [workspaceId, investigationId, investigationId, "investigation", 1,
    JSON.stringify({ title: "Revised" }), actorId]);
});

test("writes the audit row after the research row but before transaction commit", async () => {
  const pool = fakePool([{ rows: [{ payload: record }] }]);
  const adapter = createPostgresResearchAdapter({ pool });
  await adapter.insert({ workspaceId, investigationId, actorId, record, auditEvent });
  const researchIndex = pool.calls.findIndex((call) => call.text?.startsWith("INSERT INTO casefile_research_records"));
  const auditIndex = pool.calls.findIndex((call) => call.text?.startsWith("INSERT INTO casefile_audit_events"));
  const commitIndex = pool.calls.findIndex((call) => call.text === "COMMIT");
  assert.ok(researchIndex > 0);
  assert.ok(auditIndex > researchIndex);
  assert.ok(commitIndex > auditIndex);
  assert.deepEqual(pool.calls[auditIndex].values.slice(0, 8), [
    auditEvent.id, workspaceId, actorId, auditEvent.action, auditEvent.resourceType,
    auditEvent.resourceId, auditEvent.occurredAt, auditEvent.requestId,
  ]);
});

test("rolls back the research mutation when audit persistence fails", async () => {
  const auditFailure = Object.assign(new Error("audit unavailable"), { code: "08006" });
  const pool = fakePool([{ rows: [{ payload: record }] }, auditFailure]);
  const adapter = createPostgresResearchAdapter({ pool });
  await assert.rejects(adapter.insert({ workspaceId, investigationId, actorId, record, auditEvent }), auditFailure);
  assert.ok(pool.calls.some((call) => call.text?.startsWith("INSERT INTO casefile_research_records")));
  assert.ok(pool.calls.some((call) => call.text?.startsWith("INSERT INTO casefile_audit_events")));
  assert.ok(pool.calls.some((call) => call.text === "ROLLBACK"));
  assert.equal(pool.calls.at(-1).release, true);
});

test("distinguishes a missing row from a stale revision", async () => {
  const missingPool = fakePool([{ rows: [] }, { rows: [] }]);
  const missing = createPostgresResearchAdapter({ pool: missingPool });
  assert.equal(await missing.update({
    workspaceId, investigationId, id: investigationId, type: "investigation",
    expectedRevision: 1, patch: { title: "Revised" }, updatedBy: actorId, actorId, auditEvent,
  }), null);

  const stalePool = fakePool([{ rows: [] }, { rows: [{ revision: 2 }] }]);
  const stale = createPostgresResearchAdapter({ pool: stalePool });
  await assert.rejects(stale.update({
    workspaceId, investigationId, id: investigationId, type: "investigation",
    expectedRevision: 1, patch: { title: "Revised" }, updatedBy: actorId, actorId, auditEvent,
  }), (error) => error.code === "REVISION_CONFLICT");
});

test("rolls back failed transactions, releases the client, and maps uniqueness conflicts", async () => {
  const duplicate = Object.assign(new Error("unique violation"), { code: "23505" });
  const pool = fakePool([duplicate]);
  const adapter = createPostgresResearchAdapter({ pool });
  await assert.rejects(adapter.insert({ workspaceId, investigationId, actorId, record, auditEvent }),
    (error) => error.code === "DUPLICATE_ID");
  assert.ok(pool.calls.some((call) => call.text === "ROLLBACK"));
  assert.equal(pool.calls.at(-1).release, true);
});

test("rejects actor mismatch, unsafe patches, malformed cursors and unscoped records", async () => {
  const pool = fakePool();
  const adapter = createPostgresResearchAdapter({ pool });
  await assert.rejects(adapter.update({
    workspaceId, investigationId, id: investigationId, type: "investigation",
    expectedRevision: 1, patch: { title: "No" }, updatedBy: workspaceId, actorId, auditEvent,
  }), (error) => error.code === "ACTOR_MISMATCH");
  await assert.rejects(adapter.update({
    workspaceId, investigationId, id: investigationId, type: "investigation",
    expectedRevision: 1, patch: { workspaceId: "other" }, updatedBy: actorId, actorId, auditEvent,
  }), (error) => error.code === "IMMUTABLE_FIELD");
  await assert.rejects(adapter.list({
    workspaceId, investigationId, type: "investigation", limit: 10, cursor: "not-a-cursor", actorId,
  }), (error) => error.code === "INVALID_CURSOR");
  await assert.rejects(adapter.insert({
    workspaceId, investigationId, actorId, record: { ...record, workspaceId: "other" }, auditEvent,
  }), (error) => error.code === "INVALID_INPUT");
  assert.equal(pool.calls.length, 0);
});

test("discards a pooled client when rollback itself fails", async () => {
  const calls = [];
  const queryFailure = new Error("connection interrupted");
  const rollbackFailure = new Error("rollback connection failure");
  const client = {
    async query(text) {
      calls.push(text);
      if (text === "BEGIN" || text.startsWith("SELECT set_config")) return { rows: [] };
      if (text.startsWith("INSERT INTO")) throw queryFailure;
      if (text === "ROLLBACK") throw rollbackFailure;
      return { rows: [] };
    },
    release(error) { calls.push({ releaseError: error }); },
  };
  const adapter = createPostgresResearchAdapter({ pool: { async connect() { return client; } } });
  await assert.rejects(adapter.insert({ workspaceId, investigationId, actorId, record, auditEvent }), queryFailure);
  assert.equal(calls.at(-1).releaseError, rollbackFailure);
});

test("maps PostgreSQL row-level security failures to a safe authorization error", async () => {
  const denied = Object.assign(new Error("row-level security policy violation"), { code: "42501" });
  const pool = fakePool([denied]);
  const adapter = createPostgresResearchAdapter({ pool });
  await assert.rejects(adapter.insert({ workspaceId, investigationId, actorId, record, auditEvent }),
    (error) => error.code === "FORBIDDEN" && error.message === "Database policy rejected the operation");
});
