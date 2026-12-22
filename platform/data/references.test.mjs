import assert from "node:assert/strict";
import test from "node:test";
import { createResearchRepository } from "./repository.mjs";
import { createWorkspaceRequestContext } from "../security/request-context.mjs";

const now = "2026-12-22T10:00:00.000Z";

async function trustedContext() {
  const resolve = createWorkspaceRequestContext({
    verifySession: async () => ({ userId: "user-1" }),
    loadMembership: async () => ({
      userId: "user-1", workspaceId: "workspace-a", role: "investigator", status: "active",
    }),
  });
  const result = await resolve({
    request: { headers: { cookie: "verified-by-test-adapter" } },
    workspaceId: "workspace-a",
    action: "investigation.read",
  });
  assert.equal(result.ok, true);
  return result.context;
}

function base(type, id, overrides = {}) {
  return {
    type, id, workspaceId: "workspace-a", investigationId: "case-1",
    title: `Record ${id}`, createdAt: now, updatedAt: now,
    createdBy: "user-1", updatedBy: "user-1", revision: 1,
    ...overrides,
  };
}

function source(id, overrides = {}) {
  return base("source", id, { sourceType: "document", ...overrides });
}

function claim(id, overrides = {}) {
  return base("claim", id, {
    text: `Claim ${id}`, assessment: "unknown", ...overrides,
  });
}

function evidence(id, overrides = {}) {
  return base("evidence", id, {
    claimId: "claim-1", sourceId: "source-1",
    relationship: "supports", excerpt: "A source excerpt", ...overrides,
  });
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
      return { items: [], nextCursor: null };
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

test("creates evidence only when its claim and source exist in the same investigation", async () => {
  const context = await trustedContext();
  const adapter = fakeAdapter([claim("claim-1"), source("source-1")]);
  const repository = createResearchRepository({ adapter });
  const saved = await repository.create({ context, record: evidence("evidence-1") });
  assert.equal(saved.id, "evidence-1");
  assert.deepEqual(adapter.calls.slice(0, 2).map((call) => ({
    method: call.method, workspaceId: call.workspaceId, investigationId: call.investigationId,
  })), [
    { method: "findById", workspaceId: "workspace-a", investigationId: "case-1" },
    { method: "findById", workspaceId: "workspace-a", investigationId: "case-1" },
  ]);
  assert.equal(adapter.calls[2].method, "insert");
});

test("rejects missing or cross-investigation evidence references before insert", async () => {
  const context = await trustedContext();
  const adapter = fakeAdapter([
    claim("claim-1"),
    source("foreign-source", { investigationId: "case-2" }),
  ]);
  const repository = createResearchRepository({ adapter });
  await assert.rejects(repository.create({
    context, record: evidence("evidence-1", { sourceId: "foreign-source" }),
  }), (error) => error.code === "INVALID_REFERENCE" && error.details.field === "sourceId");
  assert.equal(adapter.calls.some((call) => call.method === "insert"), false);
});

test("validates every chronology source and claim reference", async () => {
  const context = await trustedContext();
  const adapter = fakeAdapter([source("source-1"), source("source-2"), claim("claim-1")]);
  const repository = createResearchRepository({ adapter });
  const saved = await repository.create({
    context,
    record: base("chronology_event", "event-1", {
      occurredAt: "2026-12-21T00:00:00.000Z",
      summary: "A documented event",
      sourceIds: ["source-1", "source-2"],
      claimIds: ["claim-1"],
    }),
  });
  assert.equal(saved.id, "event-1");
  assert.equal(adapter.calls.filter((call) => call.method === "findById").length, 3);
});

test("checks changed references before an evidence update reaches the adapter", async () => {
  const context = await trustedContext();
  const adapter = fakeAdapter([claim("claim-1"), source("source-1"), evidence("evidence-1")]);
  const repository = createResearchRepository({ adapter });
  await assert.rejects(repository.update({
    context,
    investigationId: "case-1",
    id: "evidence-1",
    type: "evidence",
    expectedRevision: 1,
    patch: { sourceId: "missing-source" },
  }), (error) => error.code === "INVALID_REFERENCE");
  assert.equal(adapter.calls.some((call) => call.method === "update"), false);
});
