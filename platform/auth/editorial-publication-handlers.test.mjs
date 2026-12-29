import assert from "node:assert/strict";
import test from "node:test";
import { createEditorialPublicationHandlers } from "./editorial-publication-handlers.mjs";

const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const storyId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const reviewerId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
function response() {
  return { statusCode: 200, payload: null, headers: {}, set(value) { Object.assign(this.headers, value); return this; }, status(value) { this.statusCode = value; return this; }, json(value) { this.payload = value; return this; } };
}
function harness({ decision = { ok: true, context: { workspaceId, actorId: reviewerId } } } = {}) {
  const calls = [];
  const service = {};
  for (const method of ["list","getReviewHistory","createDraft","saveDraft","submitForReview","assignReviewer","recordReview","approve","publish"]) {
    service[method] = async (input) => { calls.push({ method, input }); return { id: storyId, status: method === "publish" ? "published" : "draft" }; };
  }
  const resolveWorkspaceRequest = async (input) => { calls.push({ method: "authorize", input }); return decision; };
  return { calls, handlers: createEditorialPublicationHandlers({ service, resolveWorkspaceRequest }) };
}

test("journalist draft creation is authenticated and strictly allowlisted", async () => {
  const { handlers, calls } = harness();
  const res = response();
  await handlers.create({ params: { workspaceId }, body: { slug: "city-contracts", title: "City contracts", section: "investigations", format: "investigation", body: [{ type: "paragraph", text: "Verified record." }] } }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(calls[0].input.action, "publication.request");
  assert.equal(calls[1].method, "createDraft");
  assert.equal(calls[1].input.context.workspaceId, workspaceId);
});

test("draft creation rejects role or publication status over-posting before authorization", async () => {
  const { handlers, calls } = harness();
  const res = response();
  await handlers.create({ params: { workspaceId }, body: { slug: "bad", title: "Bad", section: "investigations", format: "news", status: "published" } }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(calls.length, 0);
});

test("reviewer assignment requires editor review-submit permission", async () => {
  const { handlers, calls } = harness();
  const res = response();
  await handlers.assign({ params: { workspaceId, storyId }, body: { reviewerId, reviewKind: "legal" } }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(calls[0].input.action, "review.submit");
  assert.equal(calls[1].method, "assignReviewer");
});

test("review decisions require the dedicated reviewer permission", async () => {
  const { handlers, calls } = harness();
  const res = response();
  await handlers.review({ params: { workspaceId, storyId }, body: { reviewKind: "verification", decision: "approved", rationale: "Primary records independently corroborated." } }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(calls[0].input.action, "review.decide");
  assert.equal(calls[1].method, "recordReview");
});

test("approval and release require publication-release permission", async () => {
  const { handlers, calls } = harness();
  const approved = response();
  await handlers.approve({ params: { workspaceId, storyId }, body: {} }, approved);
  assert.equal(approved.statusCode, 200);
  assert.equal(calls[0].input.action, "publication.release");
  const published = response();
  await handlers.publish({ params: { workspaceId, storyId }, body: { publicPayload: { id: "STORY-1001", slug: "city-contracts", headline: "City contract records reveal oversight gaps", dek: "A detailed account of records, decisions and unanswered questions.", section: "investigations", format: "investigation", authors: ["casefile-desk"], body: [], createdAt: "2026-12-29T00:00:00.000Z", updatedAt: "2026-12-29T00:00:00.000Z" } } }, published);
  assert.equal(published.statusCode, 200);
  assert.equal(calls[2].input.action, "publication.release");
});

test("public payload rejects unknown private fields", async () => {
  const { handlers, calls } = harness();
  const res = response();
  await handlers.publish({ params: { workspaceId, storyId }, body: { publicPayload: { slug: "city-contracts", title: "City contracts", section: "investigations", body: [], sourceNotes: "private source identity" } } }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(calls.length, 0);
});

test("denied workspace action never reaches editorial persistence", async () => {
  const { handlers, calls } = harness({ decision: { ok: false, status: 403, error: "forbidden" } });
  const res = response();
  await handlers.create({ params: { workspaceId }, body: { slug: "city-contracts", title: "City contracts", section: "investigations", format: "investigation" } }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(calls.length, 1);
});

test("editor can read assigned reviewers and append-only review decisions", async () => {
  const { handlers, calls } = harness();
  const res = response();
  await handlers.reviewHistory({ params: { workspaceId, storyId } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(calls[0].input.action, "review.read");
  assert.equal(calls[1].method, "getReviewHistory");
});
