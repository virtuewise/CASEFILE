import assert from "node:assert/strict";
import test from "node:test";
import { decideIntelligenceReview } from "./review.mjs";
import { createSourceHealthHistory } from "./source-health.mjs";
import { createIntelligenceInbox, queryIntelligenceInbox } from "./inbox.mjs";

function snapshot() {
  const generatedAt = "2026-12-22T12:00:00.000Z";
  return {
    schemaVersion: 1,
    generatedAt,
    collector: {
      name: "CASEFILE public intelligence intake",
      version: "1.1.0",
      scope: "curated-public-sources-only",
    },
    summary: {
      sourcesAttempted: 2,
      sourcesSucceeded: 1,
      itemsCollected: 2,
      correlationCandidates: 1,
      errors: 1,
    },
    sources: [
      { sourceId: "source-a", status: "ok", count: 1, httpStatus: 200, durationMs: 40, responseBytes: 512 },
      { sourceId: "source-b", status: "error", count: 1 },
    ],
    items: [
      {
        id: "item-a", sourceId: "source-a", title: "Ransomware group targets public services",
        summary: "Public reporting describes an alleged ransomware incident.",
        url: "https://publisher-a.example.test/report",
        publishedAt: generatedAt, collectedAt: generatedAt,
        tags: ["ransomware"], assessment: "unverified",
        provenance: {
          method: "public-feed", feedUrl: "https://publisher-a.example.test/rss",
          publisher: "Publisher A",
        },
      },
      {
        id: "item-b", sourceId: "source-b", title: "Cyber fraud investigation announced",
        summary: "Public agency announcement.",
        url: "https://publisher-b.example.test/notice",
        publishedAt: null, collectedAt: generatedAt,
        tags: ["cyber-fraud"], assessment: "unverified",
        provenance: {
          method: "public-feed", feedUrl: "https://publisher-b.example.test/rss",
          publisher: "Publisher B",
        },
      },
    ],
    correlationSuggestions: [{
      id: "correlation-1",
      itemIds: ["item-a", "item-b"],
      assessment: "unverified",
      attributionEstablished: false,
    }],
    errors: [{ sourceId: "source-b", message: "Feed unavailable" }],
  };
}

test("projects validated records, review states, correlations and source health", () => {
  const value = snapshot();
  const health = createSourceHealthHistory(value);
  const inbox = createIntelligenceInbox(value, { sourceHealthHistory: health });
  assert.deepEqual(inbox.counts, {
    total: 2, pending: 2, accepted: 0, dismissed: 0, duplicates: 0,
    correlationCandidates: 1, sources: 2, sourceFailures: 1,
  });
  assert.equal(inbox.items[0].sourceHealth.latestStatus, "ok");
  assert.equal(inbox.items[1].sourceHealth.latestStatus, "error");
  assert.equal(inbox.items[0].correlationIds[0], "correlation-1");
  assert.equal(inbox.items[0].assessment, "unverified");
});

test("reflects analyst decisions without promoting leads to verified findings", () => {
  const value = snapshot();
  let queue = createIntelligenceInbox(value);
  const { createIntelligenceReviewQueue } = await import("./review.mjs");
  const reviewQueue = decideIntelligenceReview(createIntelligenceReviewQueue(value), {
    itemId: "item-a",
    analystId: "analyst-1",
    decision: "accept-as-lead",
    rationale: "Retain for corroboration against primary records.",
    decidedAt: "2026-12-22T12:10:00.000Z",
  });
  queue = createIntelligenceInbox(value, { reviewQueue });
  assert.equal(queue.counts.accepted, 1);
  assert.equal(queue.counts.pending, 1);
  assert.equal(queue.items[0].leadProposal.assessment, "unverified");
  assert.equal(queue.items[0].decision.analystId, "analyst-1");
});

test("filters by text, review state, source and topic without mutation", () => {
  const inbox = createIntelligenceInbox(snapshot());
  assert.deepEqual(queryIntelligenceInbox(inbox, { text: "ransomware" }).map((item) => item.id), ["item-a"]);
  assert.deepEqual(queryIntelligenceInbox(inbox, { status: "pending", sourceId: "source-b" }).map((item) => item.id), ["item-b"]);
  assert.deepEqual(queryIntelligenceInbox(inbox, { topic: "cyber-fraud" }).map((item) => item.id), ["item-b"]);
  assert.equal(inbox.items.length, 2);
});

test("rejects unsupported statuses and mismatched review queues", () => {
  const value = snapshot();
  const inbox = createIntelligenceInbox(value);
  assert.throws(() => queryIntelligenceInbox(inbox, { status: "verified" }), /Unsupported/);
  const { createIntelligenceReviewQueue } = await import("./review.mjs");
  const mismatched = createIntelligenceReviewQueue({
    ...value,
    generatedAt: "2026-12-22T12:01:00.000Z",
  });
  assert.throws(() => createIntelligenceInbox(value, { reviewQueue: mismatched }), /timestamps do not match/);
});
