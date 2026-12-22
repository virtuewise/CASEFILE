import assert from "node:assert/strict";
import test from "node:test";
import { createWorkspaceRequestContext } from "../security/request-context.mjs";
import { createIntelligenceReviewQueue } from "./review.mjs";
import { createIntelligenceRepository } from "./repository.mjs";

const generatedAt = "2026-12-22T12:00:00.000Z";
const snapshot = {
  schemaVersion: 1,
  generatedAt,
  collector: {
    name: "CASEFILE public intelligence intake",
    version: "1.1.0",
    scope: "curated-public-sources-only",
  },
  summary: {
    sourcesAttempted: 1,
    sourcesSucceeded: 1,
    itemsCollected: 1,
    correlationCandidates: 0,
    errors: 0,
  },
  sources: [{
    sourceId: "source-a",
    status: "ok",
    count: 1,
    httpStatus: 200,
    durationMs: 20,
    responseBytes: 400,
  }],
  items: [{
    id: "source-a:item-1",
    sourceId: "source-a",
    title: "Public report of an alleged ransomware incident",
    url: "https://publisher.example.test/report",
    publishedAt: generatedAt,
    collectedAt: generatedAt,
    summary: "A public report requiring corroboration.",
    tags: ["ransomware"],
    assessment: "unverified",
    provenance: {
      method: "public-feed",
      feedUrl: "https://publisher.example.test/rss",
      publisher: "Publisher",
    },
  }],
  correlationSuggestions: [],
  errors: [],
};

async function trustedContext(role = "reviewer", userId = "analyst-1") {
  const resolve = createWorkspaceRequestContext({
    verifySession: async () => ({ userId }),
    loadMembership: async ({ userId: memberId, workspaceId }) => ({
      userId: memberId,
      workspaceId,
      role,
      status: "active",
    }),
  });
  const result = await resolve({
    request: {},
    workspaceId: "workspace-1",
    action: "review.read",
  });
  assert.equal(result.ok, true);
  return result.context;
}

function memoryAdapter(initial) {
  let state = structuredClone(initial);
  const calls = [];
  return {
    calls,
    async load(scope) {
      calls.push({ method: "load", ...scope });
      return state === null ? null : structuredClone(state);
    },
    async saveReviewDecision(input) {
      calls.push({ method: "saveReviewDecision", ...input });
      if (state.revision !== input.expectedRevision) {
        const error = new Error("revision conflict");
        error.code = "REVISION_CONFLICT";
        throw error;
      }
      state = {
        ...state,
        revision: state.revision + 1,
        reviewQueue: structuredClone(input.reviewQueue),
      };
      return {
        ...structuredClone(state),
        workspaceId: input.workspaceId,
        investigationId: input.investigationId,
      };
    },
    getState() {
      return structuredClone(state);
    },
  };
}

function initialState() {
  return {
    workspaceId: "workspace-1",
    investigationId: "investigation-1",
    revision: 1,
    snapshot,
    reviewQueue: createIntelligenceReviewQueue(snapshot),
    sourceHealthHistory: null,
  };
}

test("loads private intelligence only through trusted, workspace-scoped context", async () => {
  const adapter = memoryAdapter(initialState());
  const repository = createIntelligenceRepository({ adapter });
  const state = await repository.load({
    context: await trustedContext(),
    investigationId: "investigation-1",
  });
  assert.equal(state.revision, 1);
  assert.equal(adapter.calls[0].workspaceId, "workspace-1");
  assert.equal(adapter.calls[0].investigationId, "investigation-1");
});

test("rejects browser-forged context and roles without review permission", async () => {
  const repository = createIntelligenceRepository({ adapter: memoryAdapter(initialState()) });
  await assert.rejects(repository.load({
    context: {
      actorId: "attacker",
      workspaceId: "workspace-1",
      role: "owner",
    },
    investigationId: "investigation-1",
  }), { code: "INVALID_REQUEST_CONTEXT" });
  await assert.rejects(repository.decide({
    context: await trustedContext("investigator"),
    investigationId: "investigation-1",
    expectedRevision: 1,
    itemId: snapshot.items[0].id,
    decision: "accept-as-lead",
    rationale: "Retain for corroboration.",
    decidedAt: "2026-12-22T13:00:00.000Z",
  }), { code: "FORBIDDEN" });
});

test("persists reviewer decisions with an atomic audit-event contract", async () => {
  const adapter = memoryAdapter(initialState());
  const repository = createIntelligenceRepository({ adapter });
  const saved = await repository.decide({
    context: await trustedContext(),
    investigationId: "investigation-1",
    expectedRevision: 1,
    itemId: snapshot.items[0].id,
    decision: "accept-as-lead",
    rationale: "Retain for independent corroboration.",
    decidedAt: "2026-12-22T13:00:00.000Z",
  });
  assert.equal(saved.revision, 2);
  assert.equal(saved.reviewQueue.entries[0].status, "accepted");
  assert.equal(saved.reviewQueue.entries[0].leadProposal.assessment, "unverified");
  const write = adapter.calls.find((call) => call.method === "saveReviewDecision");
  assert.equal(write.auditEvent.eventType, "intelligence.review.decided");
  assert.equal(write.auditEvent.actorId, "analyst-1");
  assert.equal(write.auditEvent.workspaceId, "workspace-1");
  assert.equal(write.auditEvent.investigationId, "investigation-1");
  assert.equal(write.updatedBy, "analyst-1");
});

test("rejects stale revisions before attempting a write", async () => {
  const adapter = memoryAdapter(initialState());
  const repository = createIntelligenceRepository({ adapter });
  await assert.rejects(repository.decide({
    context: await trustedContext(),
    investigationId: "investigation-1",
    expectedRevision: 8,
    itemId: snapshot.items[0].id,
    decision: "dismiss",
    rationale: "Out of scope.",
    decidedAt: "2026-12-22T13:00:00.000Z",
  }), { code: "REVISION_CONFLICT" });
  assert.equal(adapter.calls.some((call) => call.method === "saveReviewDecision"), false);
});

test("does not accept cross-tenant adapter results", async () => {
  const adapter = memoryAdapter(initialState());
  const repository = createIntelligenceRepository({
    adapter: {
      ...adapter,
      async load() {
        return { ...initialState(), workspaceId: "another-workspace", investigationId: "investigation-1" };
      },
    },
  });
  await assert.rejects(repository.load({
    context: await trustedContext(),
    investigationId: "investigation-1",
  }), { code: "INVALID_ADAPTER_RESPONSE" });
});

test("requires an adapter capable of atomic review persistence", () => {
  assert.throws(() => createIntelligenceRepository({ adapter: { load() {} } }), /saveReviewDecision/);
});
