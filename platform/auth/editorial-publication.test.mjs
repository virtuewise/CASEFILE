import assert from "node:assert/strict";
import test from "node:test";
import { createEditorialPublicationService } from "./editorial-publication.mjs";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const actorId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
function harness({ rowCount = 1 } = {}) {
  const calls = [];
  const pool = {
    async connect() {
      return {
        async query(sql, values = []) {
          calls.push({ sql, values });
          if (sql.startsWith("UPDATE") || sql.startsWith("INSERT")) return { rowCount, rows: rowCount ? [{ id: values[0] ?? "story", workspace_id: workspaceId, status: "draft" }] : [] };
          return { rowCount: 0, rows: [] };
        },
        release() {},
      };
    },
  };
  return { service: createEditorialPublicationService({ pool }), calls };
}
const context = { workspaceId, actorId };

test("draft creation uses a trusted workspace actor and persists private material only in the private story table", async () => {
  const { service, calls } = harness();
  await service.createDraft({ context, story: { slug: "city-contracts", title: "City contracts", section: "investigations", format: "investigation", body: [], privateNotes: { sourceContact: "restricted" } } });
  assert.equal(calls[0].sql, "BEGIN");
  assert.match(calls[1].sql, /set_config\('casefile\.actor_id'/);
  assert.match(calls[3].sql, /INSERT INTO casefile_editorial_stories/);
  assert.match(calls[3].sql, /private_notes/);
  assert.equal(calls.at(-1).sql, "COMMIT");
});

test("review submission uses optimistic revision and only draft-like states", async () => {
  const { service, calls } = harness();
  await service.submitForReview({ context, storyId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", expectedRevision: 3 });
  assert.match(calls[3].sql, /status = 'in_review'/);
  assert.match(calls[3].sql, /revision = \$3/);
});

test("publication rejects unapproved or private projection fields before database access", async () => {
  const { service, calls } = harness();
  await assert.rejects(service.publish({ context, storyId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", publicPayload: { slug: "city-contracts", title: "City contracts", section: "investigations", body: [], privateNotes: "do not publish" } }), { code: "INVALID_PUBLIC_PAYLOAD" });
  assert.equal(calls.length, 0);
});

test("publication writes only the separately allowlisted public projection and lets the database enqueue it", async () => {
  const { service, calls } = harness();
  const publicPayload = { id: "STORY-1001", slug: "city-contracts", headline: "City contract records reveal oversight gaps", dek: "A detailed account of records, decisions and unanswered questions.", section: "investigations", format: "investigation", authors: ["casefile-desk"], body: [{ type: "paragraph", text: "Public report." }], createdAt: "2026-12-29T00:00:00.000Z", updatedAt: "2026-12-29T00:00:00.000Z" };
  await service.publish({ context, storyId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", publicPayload });
  assert.match(calls[3].sql, /publication_payload = \$3::jsonb/);
  assert.equal(JSON.parse(calls[3].values[2]).slug, "city-contracts");
  assert.equal(calls[3].values[2].includes("privateNotes"), false);
  assert.match(calls[3].sql, /status = 'approved'/);
});

test("workspace context must be a valid authenticated actor and tenant", async () => {
  const { service, calls } = harness();
  await assert.rejects(service.list({ context: { workspaceId, actorId: "not-a-uuid" } }), { code: "UNAUTHENTICATED" });
  assert.equal(calls.length, 0);
});
