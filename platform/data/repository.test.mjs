import assert from "node:assert/strict";
import test from "node:test";
import { createResearchRepository } from "./repository.mjs";

const context = Object.freeze({ actorId: "user-1", workspaceId: "workspace-a", role: "investigator" });
const otherContext = Object.freeze({ actorId: "user-2", workspaceId: "workspace-b", role: "investigator" });
const now = "2026-12-22T10:00:00.000Z";

function makeInvestigation(overrides = {}) {
  return {
    type: "investigation", id: "case-1", workspaceId: "workspace-a",
    investigationId: "case-1", title: "Case file", referenceCode: "CASE-001",
    status: "active", createdAt: now, updatedAt: now,
    createdBy: "user-1", updatedBy: "user-1", revision: 1,
    ...overrides,
  };
}

function fakeAdapter(seed = []) {
  const records = new Map(seed.map((record) => [record.id, structuredClone(record)]));
  const calls = [];
  return {
    calls,
    async insert(input) {
      calls.push({ method: "insert", ...input });
      if (records.has(input.record.id)) throw Object.assign(new Error("duplicate"), { code: "DUPLICATE_ID" });
      records.set(input.record.id, structuredClone(input.record));
      return structuredClone(input.record);
    },
    async findById(input) {
      calls.push({ method: "findById", ...input });
      const record = records.get(input.id);
      return record?.workspaceId === input.workspaceId
        && record?.investigationId === input.investigationId
        && record?.type === input.type ? structuredClone(record) : null;
    },
    async list(input) {
      calls.push({ method: "list", ...input });
      return {
        items: [...records.values()].filter((record) => record.workspaceId === input.workspaceId
          && record.investigationId === input.investigationId && record.type === input.type)
          .slice(0, input.limit).map((record) => structuredClone(record)),
        nextCursor: null,
      };
    },
    async update(input) {
      calls.push({ method: "update", ...input });
      const record = records.get(input.id);
      if (!record || record.workspaceId !== input.workspaceId
        || record.investigationId !== input.investigationId || record.type !== input.type) return null;
      if (record.revision !== input.expectedRevision) {
        throw Object.assign(new Error("revision conflict"), { code: "REVISION_CONFLICT" });
      }
      const updated = {
        ...record, ...input.patch, updatedBy: input.updatedBy,
        updatedAt: "2026-12-22T11:00:00.000Z", revision: record.revision + 1,
      };
      records.set(record.id, updated);
      return structuredClone(updated);
    },
  };
}

test("requires a complete provider adapter", () => {
  assert.throws(() => createResearchRepository(), TypeError);
  assert.throws(() => createResearchRepository({ adapter: {} }), TypeError);
});

test("creates a record with trusted actor and workspace attribution", async () => {
  const adapter = fakeAdapter();
  const repository = createResearchRepository({ adapter });
  const created = await repository.create({
    context,
    record: {
      ...makeInvestigation(), createdBy: "browser-user", updatedBy: "browser-user",
    },
  });
  assert.equal(created.createdBy, context.actorId);
  assert.equal(created.updatedBy, context.actorId);
  assert.equal(created.workspaceId, context.workspaceId);
  assert.equal(adapter.calls[0].workspaceId, context.workspaceId);
});

test("scopes reads and lists by both workspace and investigation", async () => {
  const adapter = fakeAdapter([makeInvestigation()]);
  const repository = createResearchRepository({ adapter });
  const found = await repository.get({
    context, investigationId: "case-1", id: "case-1", type: "investigation",
  });
  assert.equal(found.id, "case-1");
  const page = await repository.list({ context, investigationId: "case-1", type: "investigation" });
  assert.equal(page.items.length, 1);
  assert.equal(adapter.calls[0].workspaceId, "workspace-a");
  assert.equal(adapter.calls[0].investigationId, "case-1");
  assert.equal(adapter.calls[1].workspaceId, "workspace-a");
  assert.equal(adapter.calls[1].investigationId, "case-1");
});

test("does not reveal records from another workspace", async () => {
  const foreign = makeInvestigation({ workspaceId: "workspace-b", createdBy: "user-2", updatedBy: "user-2" });
  const adapter = fakeAdapter([foreign]);
  const repository = createResearchRepository({ adapter });
  await assert.rejects(repository.get({
    context, investigationId: "case-1", id: "case-1", type: "investigation",
  }), (error) => error.code === "RESOURCE_NOT_FOUND");
});

test("enforces role policy before adapter access", async () => {
  const adapter = fakeAdapter([makeInvestigation()]);
  const repository = createResearchRepository({ adapter });
  await assert.rejects(repository.create({
    context: { ...context, role: "reader" },
    record: {
      ...makeInvestigation({ type: "claim", title: "Claim", text: "A proposition", assessment: "unknown" }),
      type: "claim", id: "claim-1",
    },
  }), (error) => error.code === "FORBIDDEN");
  assert.equal(adapter.calls.length, 0);
});

test("uses optimistic revisions and blocks immutable-field updates", async () => {
  const adapter = fakeAdapter([makeInvestigation()]);
  const repository = createResearchRepository({ adapter });
  await assert.rejects(repository.update({
    context, investigationId: "case-1", id: "case-1", type: "investigation",
    expectedRevision: 1, patch: { workspaceId: "workspace-b" },
  }), (error) => error.code === "IMMUTABLE_FIELD");
  const updated = await repository.update({
    context, investigationId: "case-1", id: "case-1", type: "investigation",
    expectedRevision: 1, patch: { title: "Updated case title" },
  });
  assert.equal(updated.revision, 2);
  assert.equal(updated.updatedBy, context.actorId);
  assert.equal(updated.title, "Updated case title");
  await assert.rejects(repository.update({
    context, investigationId: "case-1", id: "case-1", type: "investigation",
    expectedRevision: 1, patch: { title: "Stale write" },
  }), (error) => error.code === "REVISION_CONFLICT");
});

test("rejects malformed limits, contexts, and adapter scope violations", async () => {
  const adapter = fakeAdapter([makeInvestigation()]);
  const repository = createResearchRepository({ adapter });
  await assert.rejects(repository.list({
    context, investigationId: "case-1", type: "investigation", limit: 1000,
  }), (error) => error.code === "INVALID_LIMIT");
  await assert.rejects(repository.get({
    context: { actorId: "user-1", workspaceId: "workspace-a", role: "reader" },
    investigationId: "case-1", id: "case-1", type: "investigation",
  }), (error) => error.code === "RESOURCE_NOT_FOUND");
  const leakingAdapter = {
    ...adapter,
    async list() { return { items: [makeInvestigation({ workspaceId: "workspace-b" })] }; },
  };
  const guarded = createResearchRepository({ adapter: leakingAdapter });
  await assert.rejects(guarded.list({
    context, investigationId: "case-1", type: "investigation",
  }), (error) => error.code === "RESOURCE_NOT_FOUND");
});

test("does not accept unsupported record types or missing scope identifiers", async () => {
  const repository = createResearchRepository({ adapter: fakeAdapter() });
  await assert.rejects(repository.list({ context, investigationId: "case-1", type: "unknown" }),
    (error) => error.code === "INVALID_RECORD_TYPE");
  await assert.rejects(repository.get({ context, investigationId: "", id: "x", type: "investigation" }),
    (error) => error.code === "INVALID_INPUT");
});
