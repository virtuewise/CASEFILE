import assert from "node:assert/strict";
import test from "node:test";
import { createAIInvestigatorHandlers } from "./ai-investigator-handlers.mjs";

const workspaceId = "11111111-1111-4111-8111-111111111111";
const investigationId = "22222222-2222-4222-8222-222222222222";
const findingId = "33333333-3333-4333-8333-333333333333";
const context = Object.freeze({ actorId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", workspaceId, role: "reviewer", requestId: "request-1" });
function res() {
  return { statusCode: 200, payload: null, headers: {}, set(value) { Object.assign(this.headers, value); return this; }, status(value) { this.statusCode = value; return this; }, json(value) { this.payload = value; return this; } };
}
function harness({ authorized = true, pool } = {}) {
  const calls = [];
  const db = pool || { async connect() { return { async query(sql, values) { calls.push({ sql, values }); if (sql.startsWith("SELECT f.id")) return { rows: [] }; if (sql.startsWith("SELECT id, findings FROM casefile_ai_investigation_findings")) return { rows: [{ id: findingId, findings: { summary: "Original summary", claims: [] } }] }; if (sql.includes("RETURNING id, decision")) return { rows: [{ id: findingId, decision: values[4] }] }; return { rows: [] }; }, release() {} }; } };
  const handlers = createAIInvestigatorHandlers({
    pool: db, resolveWorkspaceRequest: async ({ action }) => ({ ok: authorized, status: authorized ? 200 : 403, error: "forbidden", context, action }),
    intelligenceRepository: { async load() { return { snapshot: { schemaVersion: 1 } }; } },
    runtime: null, model: null, evaluateSignals: null, evaluatorId: null,
  });
  return { handlers, calls };
}

test("amendment accepts a summary-only change while preserving all other fields", async () => {
  const original = {
    summary: "Original summary",
    claims: [{ statement: "Claim A", status: "unverified", supportedBy: ["ev-1"] }],
    evidenceManifest: [{ evidenceId: "ev-1", sourceId: "cisa-kev", url: "https://example.org/report" }],
  };
  const calls = [];
  const pool = {
    async connect() {
      return {
        async query(sql, values) {
          calls.push({ sql, values });
          if (sql.startsWith("SELECT id, findings FROM casefile_ai_investigation_findings")) {
            return { rows: [{ id: findingId, findings: original }] };
          }
          if (sql.includes("RETURNING id, decision")) {
            return { rows: [{ id: findingId, decision: values[4], rationale: values[5], amended_findings: JSON.parse(values[6]) }] };
          }
          return { rows: [] };
        },
        release() {},
      };
    },
  };
  const { handlers } = harness({ pool });
  const response = res();
  await handlers.review({
    params: { workspaceId, investigationId, findingId },
    body: {
      decision: "amend",
      rationale: "Tightened wording without changing underlying evidence.",
      amendedFindings: {
        summary: "Amended summary with explicit uncertainty.",
        claims: [{ supportedBy: ["ev-1"], status: "unverified", statement: "Claim A" }],
        evidenceManifest: [{ url: "https://example.org/report", sourceId: "cisa-kev", evidenceId: "ev-1" }],
      },
    },
  }, response);
  assert.equal(response.statusCode, 201);
  assert.equal(calls.some((call) => call.sql === "COMMIT"), true);
  const insert = calls.find((call) => call.sql.startsWith("INSERT INTO casefile_ai_investigation_reviews"));
  assert.equal(JSON.parse(insert.values[6]).summary, "Amended summary with explicit uncertainty.");
});

test("amendment rejects changes to claims, evidence, or schema keys and rolls back", async () => {
  const original = {
    summary: "Original summary",
    claims: [{ statement: "Claim A", status: "unverified", supportedBy: ["ev-1"] }],
  };
  const calls = [];
  const pool = {
    async connect() {
      return {
        async query(sql, values) {
          calls.push({ sql, values });
          if (sql.startsWith("SELECT id, findings FROM casefile_ai_investigation_findings")) {
            return { rows: [{ id: findingId, findings: original }] };
          }
          return { rows: [] };
        },
        release() {},
      };
    },
  };
  const { handlers } = harness({ pool });
  for (const amendedFindings of [
    { summary: "New summary", claims: [{ statement: "Altered claim", status: "unverified", supportedBy: ["ev-1"] }] },
    { summary: "New summary", claims: original.claims, extra: true },
    { summary: "   ", claims: original.claims },
  ]) {
    const response = res();
    await handlers.review({
      params: { workspaceId, investigationId, findingId },
      body: { decision: "amend", rationale: "Trying to alter record.", amendedFindings },
    }, response);
    assert.equal(response.statusCode, 400);
    assert.deepEqual(response.payload, { error: "amendment_must_preserve_evidence_and_claims" });
  }
  assert.equal(calls.some((call) => call.sql === "COMMIT"), false);
  assert.equal(calls.filter((call) => call.sql === "ROLLBACK").length, 3);
});

test("review rejects missing findings, invalid payloads, and unauthorized actors", async () => {
  const emptyPool = {
    async connect() {
      return {
        async query() { return { rows: [] }; },
        release() {},
      };
    },
  };
  const missing = harness({ pool: emptyPool });
  const notFound = res();
  await missing.handlers.review({
    params: { workspaceId, investigationId, findingId },
    body: { decision: "dismiss", rationale: "Not present in scope." },
  }, notFound);
  assert.equal(notFound.statusCode, 404);
  assert.deepEqual(notFound.payload, { error: "finding_not_found" });

  const invalid = res();
  await missing.handlers.review({
    params: { workspaceId, investigationId, findingId },
    body: { decision: "accept", rationale: "Unexpected amendedFindings.", amendedFindings: { summary: "Nope" } },
  }, invalid);
  assert.equal(invalid.statusCode, 400);
  assert.deepEqual(invalid.payload, { error: "invalid_analyst_review" });

  const denied = harness({ authorized: false });
  const forbidden = res();
  await denied.handlers.review({
    params: { workspaceId, investigationId, findingId },
    body: { decision: "dismiss", rationale: "Unauthorized attempt." },
  }, forbidden);
  assert.equal(forbidden.statusCode, 403);
  assert.equal(denied.calls.length, 0);
});
