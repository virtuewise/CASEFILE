import assert from "node:assert/strict";
import test from "node:test";
import { createEditorialPublicationWorker, createGitHubPagesPublisher } from "./editorial-publication-worker.mjs";

const actorId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const workspaceId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const outboxId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const payload = {
  id: "STORY-1001",
  slug: "city-contracts",
  headline: "City contract records reveal oversight gaps",
  dek: "A detailed account of records, decisions and unanswered questions.",
  section: "investigations",
  format: "investigation",
  authors: ["casefile-desk"],
  body: [{ type: "paragraph", text: "Public report." }],
  createdAt: "2026-12-29T00:00:00.000Z",
  updatedAt: "2026-12-29T00:00:00.000Z",
};

test("GitHub publisher writes only the public story projection to the generated newsroom directory", async () => {
  const requests = [];
  const publisher = createGitHubPagesPublisher({
    token: "github-token-value-with-sufficient-length",
    repository: "virtuewise/CASEFILE",
    fetchImpl: async (url, options = {}) => {
      requests.push({ url, options });
      if (options.method === "PUT") return { ok: true, status: 201, async json() { return { commit: { sha: "commit-sha" }, content: { sha: "blob-sha" } }; } };
      return { ok: false, status: 404 };
    },
  });
  const result = await publisher.publish(payload);
  assert.equal(requests.length, 2);
  assert.match(requests[1].url, /contents\\/archive\\/src\\/data\\/editorial\\/generated\\/city-contracts\\.json/);
  assert.equal(result.commitSha, "commit-sha");
  const written = JSON.parse(Buffer.from(JSON.parse(requests[1].options.body).content, "base64").toString("utf8"));
  assert.equal(written.status, "published");
  assert.equal(written.editorial.approvalState, "approved");
  assert.equal(written.slug, "city-contracts");
  assert.equal(Object.hasOwn(written, "privateNotes"), false);
});

test("GitHub publisher updates an existing generated story using its blob SHA", async () => {
  const requests = [];
  const publisher = createGitHubPagesPublisher({
    token: "github-token-value-with-sufficient-length",
    repository: "virtuewise/CASEFILE",
    fetchImpl: async (url, options = {}) => {
      requests.push({ url, options });
      if (options.method === "PUT") return { ok: true, status: 200, async json() { return { commit: { sha: "updated-commit" } }; } };
      return { status: 200, async json() { return { sha: "existing-blob" }; } };
    },
  });
  await publisher.publish(payload);
  assert.equal(JSON.parse(requests[1].options.body).sha, "existing-blob");
});

function workerHarness({ item = { id: outboxId, workspace_id: workspaceId, story_id: outboxId, story_revision: 1, event_type: "publish", public_payload: payload }, publishError } = {}) {
  const calls = [];
  const pool = {
    async connect() {
      return {
        async query(sql, values = []) {
          calls.push({ sql, values });
          if (sql.startsWith("SELECT id, workspace_id, story_id")) return { rowCount: item ? 1 : 0, rows: item ? [item] : [] };
          if (sql.startsWith("UPDATE casefile_editorial_publication_outbox")) return { rowCount: 1, rows: [] };
          return { rowCount: 0, rows: [] };
        },
        release() {},
      };
    },
  };
  const publisher = { async publish(value) { if (publishError) throw publishError; assert.equal(value.slug, payload.slug); return { commitSha: "published-commit" }; } };
  return { worker: createEditorialPublicationWorker({ pool, publisher, actorId }), calls };
}

test("worker claims a pending outbox record, publishes it and marks it complete", async () => {
  const { worker, calls } = workerHarness();
  const result = await worker.runOnce();
  assert.equal(result.status, "published");
  assert.equal(calls.filter((call) => call.sql === "BEGIN").length, 2);
  assert.equal(calls.some((call) => call.sql.includes("FOR UPDATE SKIP LOCKED")), true);
  assert.equal(calls.some((call) => call.sql.includes("status = 'processing'")), true);
  assert.equal(calls.some((call) => call.sql.includes("status = $3")), true);
});

test("worker records a failed attempt for retry instead of losing the outbox record", async () => {
  const { worker, calls } = workerHarness({ publishError: new Error("temporary GitHub outage") });
  const result = await worker.runOnce();
  assert.equal(result.status, "failed");
  assert.match(result.error, /temporary GitHub outage/);
  assert.equal(calls.some((call) => call.sql.includes("status = $3")), true);
});

test("worker refuses an invalid actor identity before database access", () => {
  const pool = { async connect() { throw new Error("must not connect"); } };
  assert.throws(() => createEditorialPublicationWorker({ pool, publisher: { publish: async () => ({}) }, actorId: "untrusted" }), /trusted publication worker actor UUID/);
});
