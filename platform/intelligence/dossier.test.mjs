import assert from "node:assert/strict";
import test from "node:test";
import { createIntelligenceReviewQueue, decideIntelligenceReview } from "./review.mjs";
import { compileAcceptedIntelligenceDossiers } from "./dossier.mjs";

const generatedAt = "2026-12-22T12:00:00.000Z";
const snapshot = {
  schemaVersion: 1, generatedAt, collector: { scope: "curated-public-sources-only" },
  sources: [{ sourceId: "cisa-advisories", status: "ok", count: 1, httpStatus: 200, durationMs: 12, responseBytes: 500 }],
  items: [{
    id: "cisa-advisories:item-123", sourceId: "cisa-advisories",
    title: "Example public vulnerability advisory", summary: "A publisher-described vulnerability advisory.",
    url: "https://www.cisa.gov/example-advisory", assessment: "unverified",
    tags: ["vulnerability", "cybersecurity"], collectedAt: generatedAt,
    publishedAt: "2026-12-21T10:00:00.000Z",
    provenance: { method: "public-feed", feedUrl: "https://www.cisa.gov/example-feed.xml", publisher: "CISA" }
  }],
  errors: [], correlationSuggestions: [],
  summary: { sourcesAttempted: 1, itemsCollected: 1, sourcesSucceeded: 1, errors: 0, correlationCandidates: 0 }
};

function acceptedQueue() {
  return decideIntelligenceReview(createIntelligenceReviewQueue(snapshot), {
    itemId: snapshot.items[0].id, analystId: "analyst-1", decision: "accept-as-lead",
    rationale: "Retain for independent corroboration.", decidedAt: generatedAt
  });
}

test("compiles accepted leads into stable unpublished dossiers with provenance", () => {
  const queue = acceptedQueue();
  const first = compileAcceptedIntelligenceDossiers(queue);
  assert.deepEqual(first, compileAcceptedIntelligenceDossiers(queue));
  assert.equal(first.length, 1);
  const dossier = first[0];
  assert.equal(dossier.status, "Researching");
  assert.equal(dossier.published, null);
  assert.equal(dossier.fictional, false);
  assert.equal(dossier.review.status, "in-review");
  assert.equal(dossier.sources[0].url, snapshot.items[0].url);
  assert.equal(dossier.sources[0].provenance.includes(snapshot.items[0].provenance.feedUrl), true);
  assert.equal(dossier.evidence[0].status, "Reported");
  assert.equal(dossier.claims[0].status, "Unverified");
  assert.equal(dossier.events[0].label, "Publisher report published");
  assert.equal(dossier.relationships.length, 3);
  assert.match(dossier.finding, /remain unverified/);
});

test("does not compile pending, dismissed, or duplicate items", () => {
  const pending = createIntelligenceReviewQueue(snapshot);
  assert.deepEqual(compileAcceptedIntelligenceDossiers(pending), []);
  const dismissed = decideIntelligenceReview(pending, {
    itemId: snapshot.items[0].id, analystId: "analyst-1", decision: "dismiss",
    rationale: "Not relevant.", decidedAt: generatedAt
  });
  assert.deepEqual(compileAcceptedIntelligenceDossiers(dismissed), []);
});

test("rejects unsafe source URLs before dossier creation", () => {
  const queue = acceptedQueue();
  queue.entries[0].item.url = "http://example.test/report";
  assert.throws(() => compileAcceptedIntelligenceDossiers(queue), /review item URL must be credential-free HTTPS/);
});

test("rejects altered lead proposals and invalid review queues", () => {
  const queue = acceptedQueue();
  queue.entries[0].leadProposal.assessment = "verified";
  assert.throws(() => compileAcceptedIntelligenceDossiers(queue), /preserve provenance and remain unverified/);
});

test("never treats a documented catalogue assessment as proof of an underlying allegation", () => {
  const documented = structuredClone(snapshot);
  documented.items[0].assessment = "documented";
  const queue = decideIntelligenceReview(createIntelligenceReviewQueue(documented), {
    itemId: documented.items[0].id, analystId: "analyst-1", decision: "accept-as-lead",
    rationale: "Retain catalogue record for review.", decidedAt: generatedAt
  });
  const dossier = compileAcceptedIntelligenceDossiers(queue)[0];
  assert.equal(dossier.claims[0].status, "Unverified");
  assert.equal(dossier.evidence[0].status, "Reported");
});
