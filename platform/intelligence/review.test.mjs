import assert from "node:assert/strict";
import test from "node:test";
import {
  createIntelligenceReviewQueue,
  decideIntelligenceReview,
  validateIntelligenceReviewQueue,
} from "./review.mjs";

const generatedAt = "2026-12-22T12:00:00.000Z";
const item = {
  id: "feed-a:story-1",
  sourceId: "feed-a",
  sourceName: "Public Newswire",
  publisher: "Public Newswire",
  authority: "journalism",
  jurisdiction: "International",
  title: "Authorities investigate alleged ransomware incident",
  url: "https://news.example.test/story/1",
  publishedAt: "2026-12-22T10:00:00.000Z",
  collectedAt: generatedAt,
  summary: "A public report describes an alleged incident.",
  tags: ["ransomware", "law-enforcement"],
  assessment: "unverified",
  provenance: {
    method: "public-feed",
    feedUrl: "https://news.example.test/rss",
    publisher: "Public Newswire",
  },
};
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
    sourceId: "feed-a",
    status: "ok",
    count: 1,
    httpStatus: 200,
    durationMs: 18,
    responseBytes: 512,
  }],
  items: [item],
  correlationSuggestions: [],
  errors: [],
};
const decision = (overrides = {}) => ({
  itemId: item.id,
  analystId: "analyst-17",
  decision: "accept-as-lead",
  rationale: "Retain for corroboration against independent reporting.",
  decidedAt: "2026-12-22T13:00:00.000Z",
  ...overrides,
});

test("builds a pending review queue without changing source records", () => {
  const queue = createIntelligenceReviewQueue(snapshot);
  assert.equal(queue.entries.length, 1);
  assert.equal(queue.entries[0].status, "pending");
  assert.deepEqual(queue.entries[0].item, item);
  assert.deepEqual(queue.entries[0].decisions, []);
  assert.equal(validateIntelligenceReviewQueue(queue), queue);
});

test("acceptance creates an unverified lead proposal with complete provenance", () => {
  const queue = decideIntelligenceReview(createIntelligenceReviewQueue(snapshot), decision());
  const entry = queue.entries[0];
  assert.equal(entry.status, "accepted");
  assert.equal(entry.leadProposal.kind, "intelligence-lead");
  assert.equal(entry.leadProposal.assessment, "unverified");
  assert.equal(entry.leadProposal.sourceAssessment, "unverified");
  assert.equal(entry.leadProposal.sourceItemId, item.id);
  assert.deepEqual(entry.leadProposal.provenance, item.provenance);
  assert.equal(entry.decisions[0].analystId, "analyst-17");
  assert.equal(validateIntelligenceReviewQueue(queue), queue);
  assert.equal(snapshot.items[0].assessment, "unverified");
});

test("documented catalogue records do not turn an accepted lead into a finding", () => {
  const catalogueItem = {
    ...item,
    id: "kev:CVE-2026-12345",
    assessment: "documented",
    provenance: {
      method: "public-json-catalogue",
      feedUrl: "https://www.cisa.gov/known-exploited-vulnerabilities-catalog",
      publisher: "CISA",
    },
  };
  const queue = createIntelligenceReviewQueue({
    ...snapshot,
    items: [catalogueItem],
  });
  const accepted = decideIntelligenceReview(queue, decision({
    itemId: catalogueItem.id,
    rationale: "Track as a documented catalogue entry; no criminal attribution.",
  }));
  assert.equal(accepted.entries[0].leadProposal.sourceAssessment, "documented");
  assert.equal(accepted.entries[0].leadProposal.assessment, "unverified");
});

test("dismissal records an analyst rationale without creating a lead", () => {
  const queue = decideIntelligenceReview(createIntelligenceReviewQueue(snapshot), decision({
    decision: "dismiss",
    rationale: "Not relevant to the current research scope.",
  }));
  assert.equal(queue.entries[0].status, "dismissed");
  assert.equal(Object.hasOwn(queue.entries[0], "leadProposal"), false);
});

test("duplicate decisions require a different item in the same queue", () => {
  const second = { ...item, id: "feed-a:story-2", url: "https://news.example.test/story/2" };
  const queue = createIntelligenceReviewQueue({
    ...snapshot,
    summary: { ...snapshot.summary, itemsCollected: 2 },
    sources: [{ ...snapshot.sources[0], count: 2 }],
    items: [item, second],
  });
  assert.throws(() => decideIntelligenceReview(queue, decision({
    decision: "mark-duplicate",
    duplicateOf: "missing-item",
  })), /Duplicate target/);
  const result = decideIntelligenceReview(queue, decision({
    decision: "mark-duplicate",
    duplicateOf: second.id,
  }));
  assert.equal(result.entries[0].status, "duplicate");
  assert.equal(result.entries[0].decisions[0].duplicateOf, second.id);
});

test("terminal decisions cannot be overwritten or silently revised", () => {
  const queue = decideIntelligenceReview(createIntelligenceReviewQueue(snapshot), decision());
  assert.throws(() => decideIntelligenceReview(queue, decision({
    decision: "dismiss",
    decidedAt: "2026-12-22T14:00:00.000Z",
  })), /terminal review decision/);
});

test("rejects unsafe URLs, missing provenance, and invalid actor attribution", () => {
  assert.throws(() => createIntelligenceReviewQueue({
    ...snapshot,
    items: [{ ...item, url: "http://news.example.test/story/1" }],
  }), /credential-free HTTPS/);
  assert.throws(() => createIntelligenceReviewQueue({
    ...snapshot,
    items: [{ ...item, provenance: null }],
  }), /provenance/);
  assert.throws(() => decideIntelligenceReview(
    createIntelligenceReviewQueue(snapshot),
    decision({ analystId: " " }),
  ), /analystId/);
});

test("rejects tampered accepted proposals and inconsistent queue state", () => {
  const queue = decideIntelligenceReview(createIntelligenceReviewQueue(snapshot), decision());
  const tampered = structuredClone(queue);
  tampered.entries[0].leadProposal.provenance.method = "invented";
  assert.throws(() => validateIntelligenceReviewQueue(tampered), /preserve provenance/);
  const inconsistent = structuredClone(queue);
  inconsistent.entries[0].status = "pending";
  assert.throws(() => validateIntelligenceReviewQueue(inconsistent), /Pending review entries/);
});
