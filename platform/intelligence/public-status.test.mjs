import test from "node:test";
import assert from "node:assert/strict";
import { createPublicCollectionStatus } from "./public-status.mjs";

const snapshot = {
  generatedAt: "2026-12-22T21:22:38.633Z",
  summary: { sourcesAttempted: 2, sourcesSucceeded: 1, itemsCollected: 2, errors: 1 },
  sources: [
    { sourceId: "uk-ncsc", status: "ok", count: 2, httpStatus: 200, durationMs: 100 },
    { sourceId: "cisa-advisories", status: "error", count: 0, httpStatus: null, durationMs: null }
  ],
  items: [{ title: "UNREVIEWED ITEM MUST NEVER BE COPIED", summary: "private intake data" }]
};
const reviewQueue = { entries: [{ status: "pending", item: { title: "PRIVATE LEAD" } }, { status: "pending" }] };

test("public status contains only aggregate counts and allowlisted source health", () => {
  const status = createPublicCollectionStatus(snapshot, reviewQueue, { runId: 123, publishedCount: 0 });
  assert.equal(status.summary.itemsCollected, 2);
  assert.equal(status.summary.itemsPendingReview, 2);
  assert.equal(status.summary.itemsPublished, 0);
  assert.deepEqual(status.sources.map((source) => source.sourceId), ["uk-ncsc", "cisa-advisories"]);
  assert.equal(JSON.stringify(status).includes("UNREVIEWED ITEM"), false);
  assert.equal(JSON.stringify(status).includes("PRIVATE LEAD"), false);
});

test("unknown source identifiers fail closed", () => {
  assert.throws(() => createPublicCollectionStatus({
    ...snapshot,
    sources: [{ sourceId: "untrusted-source", status: "ok", count: 1 }]
  }, reviewQueue, { runId: 123 }), /Unknown source id/);
});

test("invalid counts and malformed source health fail closed", () => {
  assert.throws(() => createPublicCollectionStatus({
    ...snapshot,
    summary: { ...snapshot.summary, itemsCollected: -1 }
  }, reviewQueue, { runId: 123 }), /Invalid collection summary/);
  assert.throws(() => createPublicCollectionStatus({
    ...snapshot,
    sources: [{ sourceId: "uk-ncsc", status: "unknown", count: 1 }]
  }, reviewQueue, { runId: 123 }), /Invalid source health/);
});

test("source success and error counts must reconcile with per-source health", () => {
  assert.throws(() => createPublicCollectionStatus({
    ...snapshot,
    summary: { ...snapshot.summary, sourcesSucceeded: 2 }
  }, reviewQueue, { runId: 123 }), /Successful source count/);
});
