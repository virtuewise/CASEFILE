import assert from "node:assert/strict";
import test from "node:test";
import { createIntelligenceReviewQueue, decideIntelligenceReview } from "./review.mjs";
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
      sourcesAttempted: 3,
      sourcesSucceeded: 2,
      itemsCollected: 2,
      correlationCandidates: 1,
      errors: 1,
    },
    sources: [
      { sourceId: "source-a", status: "ok", count: 1, httpStatus: 200, durationMs: 40, responseBytes: 512 },
      { sourceId: "source-b", status: "ok", count: 1, httpStatus: 200, durationMs: 55, responseBytes: 640 },
      { sourceId: "source-c", status: "error", count: 0 },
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
    errors: [{ sourceId: "source-c", message: "Feed unavailable" }],
  };
}

test("projects validated records, review states, correlations and source health", () => {
  const value = snapshot();
  const health = createSourceHealthHistory(value);
  const inbox = createIntelligenceInbox(value, { sourceHealthHistory: health });
  assert.deepEqual(inbox.counts, {
    total: 2, pending: 2, accepted: 0, dismissed: 0, duplicates: 0,
    correlationCandidates: 1, sources: 3, sourceFailures: 1,
  });
  assert.equal(inbox.items[0].sourceHealth.latestStatus, "ok");
  assert.equal(inbox.items[1].sourceHealth.latestStatus, "ok");
  assert.equal(inbox.items[0].correlationIds[0], "correlation-1");
  assert.equal(inbox.items[0].assessment, "unverified");
});

test("reflects analyst decisions without promoting leads to verified findings", () => {
  const value = snapshot();
  const reviewQueue = decideIntelligenceReview(createIntelligenceReviewQueue(value), {
    itemId: "item-a",
    analystId: "analyst-1",
    decision: "accept-as-lead",
    rationale: "Retain for corroboration against primary records.",
    decidedAt: "2026-12-22T12:10:00.000Z",
  });
  const inbox = createIntelligenceInbox(value, { reviewQueue });
  assert.equal(inbox.counts.accepted, 1);
  assert.equal(inbox.counts.pending, 1);
  assert.equal(inbox.items[0].leadProposal.assessment, "unverified");
  assert.equal(inbox.items[0].decision.analystId, "analyst-1");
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
  const mismatched = createIntelligenceReviewQueue({
    ...value,
    generatedAt: "2026-12-22T12:01:00.000Z",
  });
  assert.throws(() => createIntelligenceInbox(value, { reviewQueue: mismatched }), /timestamps do not match/);
});


test("rejects missing, extra, or altered review records before projection", () => {
  const value = snapshot();
  const queue = createIntelligenceReviewQueue(value);

  const missing = structuredClone(queue);
  missing.entries.pop();
  assert.throws(
    () => createIntelligenceInbox(value, { reviewQueue: missing }),
    /exactly the snapshot items/,
  );

  const extra = structuredClone(queue);
  extra.entries.push({
    ...structuredClone(extra.entries[0]),
    itemId: "item-extra",
    item: { ...structuredClone(extra.entries[0].item), id: "item-extra" },
  });
  assert.throws(
    () => createIntelligenceInbox(value, { reviewQueue: extra }),
    /exactly the snapshot items/,
  );

  const altered = structuredClone(queue);
  altered.entries[0].item.title = "Tampered title";
  assert.throws(
    () => createIntelligenceInbox(value, { reviewQueue: altered }),
    /exactly match the collection snapshot/,
  );
});

test("indexes overlapping correlations without changing per-item correlation order", () => {
  const value = snapshot();
  value.items.push({
    ...structuredClone(value.items[1]),
    id: "item-c",
    title: "Additional cyber fraud reporting",
    url: "https://publisher-b.example.test/follow-up",
  });
  value.sources.find((source) => source.sourceId === "source-b").count = 2;
  value.summary.itemsCollected = 3;
  value.correlationSuggestions = [
    { id: "correlation-first", itemIds: ["item-b", "item-a"], assessment: "unverified", attributionEstablished: false },
    { id: "correlation-second", itemIds: ["item-a", "item-c"], assessment: "unverified", attributionEstablished: false },
    { id: "correlation-third", itemIds: ["item-b", "item-c"], assessment: "unverified", attributionEstablished: false },
  ];
  value.summary.correlationCandidates = 3;

  const inbox = createIntelligenceInbox(value);
  assert.deepEqual(inbox.items[0].correlationIds, ["correlation-first", "correlation-second"]);
  assert.deepEqual(inbox.items[1].correlationIds, ["correlation-first", "correlation-third"]);
  assert.deepEqual(inbox.items[2].correlationIds, ["correlation-second", "correlation-third"]);
});
